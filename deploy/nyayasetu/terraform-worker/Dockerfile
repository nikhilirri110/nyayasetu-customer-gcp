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
# Validate the locked AWS plugin on the worker platform without touching remote state.
# Installation alone may succeed even when the installed package fails validation.
RUN cd /opt/nyayasetu/terraform-aws \
    && terraform init -backend=false -input=false -lockfile=readonly -no-color \
    && terraform validate -no-color \
    && rm -rf .terraform
USER 10001:10001
EXPOSE 8798
CMD ["node", "server.mjs"]
