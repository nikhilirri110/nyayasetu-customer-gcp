FROM hashicorp/terraform:1.9.8 AS terraform

FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates awscli \
    && update-ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    HOME=/tmp \
    TYPE3_TERRAFORM_ROOT=/opt/nyayasetu/terraform \
    TYPE3_WORK_ROOT=/tmp/type3-worker

COPY --from=terraform /bin/terraform /usr/local/bin/terraform
WORKDIR /srv/terraform-worker
COPY deploy/nyayasetu/terraform-worker/*.mjs ./
COPY deploy/nyayasetu/type3-firm.mjs ./type3-firm.mjs
COPY deploy/nyayasetu/terraform/main.tf \
     deploy/nyayasetu/terraform/customer-managed.tf.tmpl \
     deploy/nyayasetu/terraform/variables.tf \
     deploy/nyayasetu/terraform/outputs.tf \
     deploy/nyayasetu/terraform/versions.tf \
     deploy/nyayasetu/terraform/.terraform.lock.hcl \
     /opt/nyayasetu/terraform/
COPY deploy/nyayasetu/terraform/scripts/startup.sh.tftpl /opt/nyayasetu/terraform/scripts/startup.sh.tftpl
COPY deploy/nyayasetu/terraform-aws/ /opt/nyayasetu/terraform-aws/

RUN mkdir -p /opt/nyayasetu/terraform/scripts /tmp/type3-worker \
    && chown -R 10001:10001 /srv/terraform-worker /opt/nyayasetu/terraform /opt/nyayasetu/terraform-aws /tmp/type3-worker
# Install both locked providers into an immutable unpacked filesystem mirror.
# Each job symlinks the provider from this mirror rather than downloading and
# unpacking another hundreds-of-MiB copy into the shared 1 GiB /tmp filesystem.
RUN set -eu; \
    mirror=/opt/nyayasetu/terraform-providers; \
    mkdir -p "$mirror"; \
    for module in terraform terraform-aws; do \
        root="/opt/nyayasetu/$module"; \
        terraform -chdir="$root" init -backend=false -input=false -lockfile=readonly -no-color; \
        cp -a "$root/.terraform/providers/." "$mirror/"; \
        rm -rf "$root/.terraform"; \
    done
COPY deploy/nyayasetu/terraform-worker/providers.tfrc /etc/terraformrc
ENV TF_CLI_CONFIG_FILE=/etc/terraformrc
USER 10001:10001
# Re-initialize from the runtime mirror and validate as the actual worker UID.
# No remote backend, credentials, or provider API calls are needed.
RUN set -eu; \
    for module in terraform terraform-aws; do \
        export TF_DATA_DIR="/tmp/validate-$module"; \
        terraform -chdir="/opt/nyayasetu/$module" init -backend=false -input=false -lockfile=readonly -no-color; \
        terraform -chdir="/opt/nyayasetu/$module" validate -no-color; \
        rm -rf "$TF_DATA_DIR"; \
    done; \
    customer="$(mktemp -d)"; \
    cp -a /opt/nyayasetu/terraform/. "$customer/"; \
    mv "$customer/customer-managed.tf.tmpl" "$customer/main.tf"; \
    export TF_DATA_DIR="$customer/.terraform"; \
    terraform -chdir="$customer" init -backend=false -input=false -lockfile=readonly -no-color; \
    terraform -chdir="$customer" validate -no-color; \
    rm -rf "$customer"
EXPOSE 8798
CMD ["node", "server.mjs"]
