# Setup

## Requirements

To run or build the software, NodeJs version 20 or higher must be installed.
If you use GNU/Linux, you should follow the instruction published [here](https://nodejs.org/en/download).

## Installation

To install the package move in the root of project directory and run:

> npm i

## Run locally

To run the software in local run:

> npm run start

After the initialization the page will be available to http://localhost:5173

## Run with Docker

Each published GitHub release builds the image and pushes it to GitHub Container Registry. For this repository the image is `ghcr.io/italia/openid-federation-browser`. A stable release is tagged with the version (`0.18.0`), the major.minor (`0.18`), the git tag, and `latest`. A pre-release gets the version tags but does not move `latest`.

```bash
docker pull ghcr.io/italia/openid-federation-browser:latest
docker run --rm -p 8081:80 ghcr.io/italia/openid-federation-browser:latest
```

The application is then available at http://localhost:8081.

The package is private until its visibility is set to public in the GitHub package settings. A private package requires `docker login ghcr.io` before `docker pull`.

To build the image yourself instead:

```bash
docker build -t openid-federation-browser .
docker run --rm -p 8081:80 openid-federation-browser
```

`VITE_*` options are read when the image is built, not when the container starts. Pass the ones you need as build arguments (the same names as in `.env`):

```bash
docker build -t openid-federation-browser \
  --build-arg VITE_GITHUB_URL=https://github.com/italia/openid-federation-browser \
  --build-arg VITE_CORS_PROXY=https://corsproxy.io/?url= \
  .
```

The container serves the static interface. Requests the browser makes to federation endpoints are still subject to CORS. Use a browser extension or a CORS proxy, as described in [CORS restriction](#cors-restriction).

## Build and deploy

### Page options

In the .env file there are some option that can be optionally set:

```
# VITE_CORS_PROXY=https://corsproxy.io/?url=
# VITE_GITHUB_URL=
# VITE_BASE_PATH=/
# VITE_CORS_DOCS_URL=/
# VITE_VERSION=1.0.0
# VITE_SUB_STATEMENT_SCHEMA=
```

- VITE_CORS_PROXY: sets an url of a service that provide CORS suppression.
- VITE_GITHUB_URL: sets the url of the github repository.
- VITE_BASE_PATH: sets the base path of the application.
- VITE_CORS_DOCS_URL: sets the url where read about the CORS documentation.
- VITE_VERSION: sets the version in the header.
- VITE_SUB_STATEMENT_SCHEMA: sets the url of the schema for the subordinate statement.

Entity configuration checks use the JSON schemas in `src/lib/openid-federation/schemas/entity-configuration/`. OpenID Federation 1.0 is selected by default. Any other `*.schema.json` file added to that folder appears in the schema selector.

### Basename

To set a basename different from the root you can set the base variable inside the vite.config.js file like this example:

```
export default defineConfig({
  base: '/openid-federation-browser/',
  build: {...},
  plugins: [...],
});
```

The base value must be the same of the VITE_BASE_PATH variable in the .env file.

### Build

To build the project to an HTML optimized version run the following command:

> npm run build

A directory named "build" will be created containing a web page that can be hosted from a web server like Nginx or similar.

### Host with Nginx

After the Nginx, the domain and certificates setup you need to determinate where the page HTML files needs to be copied.
You can find the path searching for the configuration contained in /etc/nginx/sites-enabled/ where the filename matches your domain.
You will find the html path under the "root" option like this example:

```
server {
        listen 80;
        listen [::]:80;

        root /var/www/your_domain/html;
        index index.html index.htm index.nginx-debian.html;

        server_name your_domain www.your_domain;

        location / {
                try_files $uri $uri/ =404;
        }
}
```

You can copy the content of the directory "build" inside the html one.

## CORS restriction

To run every the app without cors restriction you have two possibilities: one is to install any browser plug-in that suppresses CORS such as "CORS Everywere" for Firefox or use a self hosted or remote cors proxy server.

### Nginx as a Forwarder Proxy

Nginx can be used as a forward proxy on the same host using adding a server or a route that handle the traffic.
Below you can find an example of configuration that exposes the port 8888 to proxy the traffic.

```
server {
    listen 8888;

    location / {
        resolver 8.8.8.8;

        proxy_pass $arg_url;
    }
}
```

An example url of proxied GET request using a preselected Trust Anchor Entity Configuration:

> localhost:8888?url=https://oidc.registry.servizicie.interno.gov.it/.well-known/openid-federation

### A self hosted service

A simple self hosted proxy can be also used like the one contained in the bin directary that can be launched using the command:

> npm run proxy

### A third party service

There are other third party service on-line that can be used to proxy the request like corsproxy.io or corsmirror.com that can be used valoraizing the variiable 'VITE_CORS_PROXY' in .env .
