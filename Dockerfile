# Hosted Impact Pathway Editor: the editor plus a small backend that provides an
# assistant model without users needing an API key (see README.md, "Hosting").
#   docker build --build-arg VERSION=v1.2.3 -t impact-pathway-editor .
# The skill submodule must be checked out (git submodule update --init).
FROM python:3.13-alpine

ARG VERSION=dev
WORKDIR /app
COPY build.py ./
COPY src ./src
COPY vendor ./vendor
COPY impact-pathway-interview/SKILL.md ./impact-pathway-interview/SKILL.md
COPY impact-pathway-interview/references ./impact-pathway-interview/references
RUN python3 build.py --version "$VERSION" \
 && mv impact-pathway-editor.html index.html \
 && rm -rf build.py src vendor impact-pathway-interview
COPY server/server.py ./

ENV PORT=8080 PYTHONUNBUFFERED=1
EXPOSE 8080
USER nobody
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1
LABEL org.opencontainers.image.source="https://github.com/IPK-BIT/impact-pathway-editor" \
      org.opencontainers.image.description="Impact Pathway Editor with a provided assistant model"
CMD ["python3", "server.py"]
