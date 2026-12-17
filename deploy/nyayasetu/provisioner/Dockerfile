# Nyaya Setu provisioner: runs `ns` jobs for the console. Holds the Docker
# socket, so it sits only on the console's private network and accepts only
# signed requests (sign.mjs).
FROM docker:27-cli
RUN apk add --no-cache bash nodejs aws-cli coreutils procps curl
WORKDIR /srv
COPY server.mjs sign.mjs jobs.mjs ./
ENV NS_HOME=/opt/nyayasetu
RUN ln -s /opt/nyayasetu/src/deploy/nyayasetu/ns /usr/local/bin/ns
EXPOSE 8799
# The docker:cli entrypoint would run this as a docker subcommand.
ENTRYPOINT ["node", "server.mjs"]
