FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG VITE_CORS_PROXY
ARG VITE_GITHUB_URL
ARG VITE_BASE_PATH
ARG VITE_CORS_DOCS_URL
ARG VITE_VERSION
ENV VITE_CORS_PROXY=$VITE_CORS_PROXY \
    VITE_GITHUB_URL=$VITE_GITHUB_URL \
    VITE_BASE_PATH=$VITE_BASE_PATH \
    VITE_CORS_DOCS_URL=$VITE_CORS_DOCS_URL \
    VITE_VERSION=$VITE_VERSION

RUN npm run build

FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/build /usr/share/nginx/html

EXPOSE 80
