# malviz developer entry points. See README.md for the full walkthrough.
DATABASE_URL ?= postgres://malviz:malviz@localhost:5434/malviz?sslmode=disable
export DATABASE_URL
TAG ?= dev
KIND_CLUSTER ?= malviz
# The kubectl context kind gives the cluster. Every kubectl command names it,
# so it reaches this cluster whatever the current context is.
KIND_CONTEXT ?= kind-$(KIND_CLUSTER)
KUBECTL = kubectl --context $(KIND_CONTEXT)

# The lockfile keeps versions and integrity hashes but no tarball addresses:
# npm asks the registry web/.npmrc names where each package is. Addresses in
# it would tie it to one registry, and npm 12 (in the web image) refuses the
# ones Chainguard Libraries gives for packages it passes on from upstream
# (EALLOWREMOTE). Every npm command run from here writes it that way.
export npm_config_omit_lockfile_registry_resolved = true

# The web image installs from the registry that web/.npmrc names (written by
# "chainctl auth configure-npm"). The file holds a token, so it is handed to
# the build as a secret and is in no layer of the image. The token is the one
# of your Chainguard login and lasts an hour at most, so every target that
# installs from the registry renews it first, if the registry refuses it
# (hack/npm-auth.sh).
comma := ,
NPMRC_SECRET = $(if $(wildcard web/.npmrc),--secret id=npmrc$(comma)src=web/.npmrc)
# The Go images download modules from $(GOPROXY) when it is set. NETRC names
# a netrc file with the credentials for it, when it needs any.
GO_BUILD_ARGS = $(if $(GOPROXY),--build-arg GOPROXY=$(GOPROXY)) $(if $(GONOSUMDB),--build-arg GONOSUMDB=$(GONOSUMDB)) \
  $(if $(NETRC),--secret id=netrc$(comma)src=$(NETRC))

.PHONY: build test npm-auth run-api run-web db-up db-down ingest-all ingest-mal ingest-blocklist ingest-sync ingest-public \
  reclassify aggregate images manifests kind-up kind-load kind-token kind-sync kind-deploy kind-redeploy kind-redeploy-api \
  kind-redeploy-web kind-down

build:            ## Build the Go binaries into bin/
	go build -o bin/api ./cmd/api
	go build -o bin/ingest ./cmd/ingest

test: web/node_modules/.package-lock.json ## Unit tests and type-check the frontend
	go test ./...
	go vet ./...
	cd web && npm run typecheck

# The frontend toolchain, installed from the lockfile on a fresh checkout and
# again whenever the lockfile changes.
web/node_modules/.package-lock.json: web/package-lock.json
	@hack/npm-auth.sh
	cd web && npm ci --no-audit --no-fund

# The lockfile itself, which the web image and "npm ci" both need. It is
# committed, so this runs only where there is none yet; it resolves from the
# registry web/.npmrc names and installs nothing.
web/package-lock.json:
	@hack/npm-auth.sh
	cd web && npm install --package-lock-only --no-audit --no-fund

npm-auth:         ## Renew the Chainguard Libraries token in web/.npmrc, if the registry no longer accepts it
	@hack/npm-auth.sh

db-up:            ## Start a local PostgreSQL (Chainguard image) on :5434
	docker run -d --name malviz-pg -e POSTGRES_PASSWORD=malviz -e POSTGRES_USER=malviz -e POSTGRES_DB=malviz \
	  --shm-size=512m \
	  -p 5434:5432 -v malviz-pgdata:/var/lib/postgresql/data cgr.dev/chainguard/postgres:latest \
	  -c shared_buffers=512MB -c work_mem=128MB -c maintenance_work_mem=256MB -c max_wal_size=2GB

db-down:          ## Stop and remove the local PostgreSQL container (data volume is kept)
	docker rm -f malviz-pg

run-api: build    ## Run the API on :8081 against DATABASE_URL
	./bin/api -addr :8081

run-web: npm-auth ## Run the Vite dev server on :5174 (proxies /api to :8081)
	cd web && npm install && npm run dev

# The block list is read with your own Chainguard login (chainctl auth token),
# or with the token in $CHAINGUARD_TOKEN.
ingest-all: build ## Full load: the MAL-ID database, the whole block list, the public lists, then aggregate
	./bin/ingest all

ingest-mal: build ## Load the MAL-ID database
	./bin/ingest mal

ingest-blocklist: build ## Load the whole block list (about 20 minutes) and mark what has left it
	./bin/ingest blocklist

ingest-sync: build ## The MAL-ID database, and the block list rows added since the last load
	./bin/ingest sync

ingest-public: build ## Load the public lists
	./bin/ingest public $(LISTS)

reclassify: build ## Read every stored block's class again from what its row says, then aggregate
	./bin/ingest reclassify

aggregate: build  ## Rebuild derived tables only
	./bin/ingest aggregate

images: npm-auth web/package-lock.json ## Build the three container images (tag: $(TAG))
	docker build -f build/Dockerfile.api    $(GO_BUILD_ARGS) -t malviz-api:$(TAG) .
	docker build -f build/Dockerfile.ingest $(GO_BUILD_ARGS) -t malviz-ingest:$(TAG) .
	docker build -f build/Dockerfile.web    $(NPMRC_SECRET)  -t malviz-web:$(TAG) .

deploy/k8s/base/sources.yaml: configs/sources.yaml  ## kustomize can only read files under its own directory
	cp configs/sources.yaml deploy/k8s/base/sources.yaml

manifests: deploy/k8s/base/sources.yaml ## Render the kind overlay to stdout
	kubectl kustomize deploy/k8s/overlays/kind

kind-up:          ## Create a local kind cluster with port 30081 mapped to localhost:8001
	kind create cluster --name $(KIND_CLUSTER) --config hack/kind.yaml

kind-load: images ## Load locally built images into kind
	kind load docker-image malviz-api:$(TAG) malviz-ingest:$(TAG) malviz-web:$(TAG) --name $(KIND_CLUSTER)

# The ingest jobs read the block list with a Chainguard token kept in a
# Secret. A token from "chainctl auth token" lasts about an hour, so this is
# run before a load; a deployment that is to load unattended needs a
# longer-lived identity (see README.md).
kind-token:       ## Put your current Chainguard token in the cluster's Secret (run before kind-deploy, and before any later load)
	@$(KUBECTL) apply -f deploy/k8s/base/namespace.yaml
	@$(KUBECTL) -n malviz create secret generic malviz-chainguard --from-literal=token="$$(chainctl auth token)" \
	  --dry-run=client -o yaml | $(KUBECTL) apply -f -

# The scheduled loads are suspended on kind, since the token would have run
# out by the time they start. This runs the hourly one once, with a fresh token.
kind-sync: kind-token ## Refresh the token, then load what is new (MAL-ID database, block list rows since the last load)
	$(KUBECTL) -n malviz create job --from=cronjob/malviz-ingest-sync malviz-sync-$$(date +%s)

kind-deploy: deploy/k8s/base/sources.yaml ## Apply the kind overlay (db, api, web, cronjobs; the bootstrap job starts the full load)
	$(KUBECTL) apply -k deploy/k8s/overlays/kind
	$(KUBECTL) -n malviz rollout status statefulset/malviz-db --timeout=180s
	$(KUBECTL) -n malviz rollout status deployment/malviz-api --timeout=180s
	$(KUBECTL) -n malviz rollout status deployment/malviz-web --timeout=180s
	@echo "Open http://localhost:8001 once the bootstrap job has finished: $(KUBECTL) -n malviz logs -f job/malviz-ingest-bootstrap"

kind-redeploy: kind-redeploy-api kind-redeploy-web ## Put the API and the web front end as checked out onto a running kind cluster; the database, its data and the ingest jobs are not touched

# One of the two on its own. The image is rebuilt and loaded, and the
# Deployment restarted, which is what makes it run the new image: the tag does
# not change and the image is not pulled again.
kind-redeploy-api: ## Rebuild, load and restart the API alone
	docker build -f build/Dockerfile.api $(GO_BUILD_ARGS) -t malviz-api:$(TAG) .
	kind load docker-image malviz-api:$(TAG) --name $(KIND_CLUSTER)
	$(KUBECTL) -n malviz rollout restart deployment/malviz-api
	$(KUBECTL) -n malviz rollout status deployment/malviz-api --timeout=180s

kind-redeploy-web: npm-auth web/package-lock.json ## Rebuild, load and restart the web front end alone
	docker build -f build/Dockerfile.web $(NPMRC_SECRET) -t malviz-web:$(TAG) .
	kind load docker-image malviz-web:$(TAG) --name $(KIND_CLUSTER)
	$(KUBECTL) -n malviz rollout restart deployment/malviz-web
	$(KUBECTL) -n malviz rollout status deployment/malviz-web --timeout=180s

kind-down:
	kind delete cluster --name $(KIND_CLUSTER)
