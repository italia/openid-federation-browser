# Same checks as the GitHub workflows: typecheck, lint, format, unit tests,
# npm audit, production build, and Cypress.

BROWSER := $(shell \
	if command -v google-chrome >/dev/null 2>&1 || command -v google-chrome-stable >/dev/null 2>&1; then \
		echo chrome; \
	elif command -v chromium >/dev/null 2>&1 || command -v chromium-browser >/dev/null 2>&1; then \
		echo chromium; \
	else \
		echo chrome; \
	fi)

.PHONY: ci install typecheck lint format test audit build e2e

ci: install typecheck lint format test audit build e2e

install:
	npm install

typecheck:
	npm run typecheck

lint:
	npm run lint

format:
	npm run format:check

test:
	npm test

audit:
	npm audit --audit-level=moderate

build:
	npm run build

e2e: build
	@set -e; \
	started=; \
	if ! curl -sf -o /dev/null --max-time 2 http://127.0.0.1:5173; then \
		npm start > /tmp/openid-federation-browser-e2e.log 2>&1 & \
		echo $$! > /tmp/openid-federation-browser-e2e.pid; \
		started=1; \
		i=0; \
		until curl -sf -o /dev/null --max-time 2 http://127.0.0.1:5173; do \
			i=$$((i + 1)); \
			if [ $$i -gt 60 ]; then \
				echo "dev server did not start"; \
				cat /tmp/openid-federation-browser-e2e.log; \
				exit 1; \
			fi; \
			sleep 1; \
		done; \
	fi; \
	status=0; \
	npx cypress run --browser $(BROWSER) || status=$$?; \
	if [ -n "$$started" ]; then \
		kill "$$(cat /tmp/openid-federation-browser-e2e.pid)" || true; \
		rm -f /tmp/openid-federation-browser-e2e.pid; \
	fi; \
	exit $$status
