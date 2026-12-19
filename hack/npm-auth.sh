#!/bin/sh
# Renews the token npm uses for Chainguard Libraries, when it has run out.
#
# "chainctl auth configure-npm" writes web/.npmrc with the token of your
# Chainguard login, which lasts an hour at most. After that the registry
# answers 401 and every install fails, the one in the web image build
# included. This asks the registry for one package; if it refuses the
# credentials, the same chainctl command is run again (it opens a browser when
# the login itself has run out).
#
# Everything else is left alone: another registry, credentials that still
# work, and a failure that is not about credentials, which the npm command
# that follows reports itself.
set -eu
cd "$(dirname "$0")/../web"

registry=$(npm config get registry)
case "$registry" in
*://libraries.cgr.dev/*) ;;
*) exit 0 ;;
esac

# One of the packages web/package.json lists.
probe() { npm view react version 2>&1; }

if out=$(probe); then
	exit 0
fi
case "$out" in
*E401*) ;;
*) exit 0 ;;
esac

if ! command -v chainctl >/dev/null 2>&1; then
	echo "npm-auth: $registry refuses the credentials in web/.npmrc, and chainctl is not on the path to renew them." >&2
	exit 1
fi
echo "npm-auth: $registry refuses the credentials in web/.npmrc (a login token lasts an hour): running chainctl auth configure-npm" >&2
chainctl auth configure-npm

if ! out=$(probe); then
	echo "npm-auth: $registry still refuses npm after chainctl auth configure-npm:" >&2
	echo "$out" >&2
	exit 1
fi
