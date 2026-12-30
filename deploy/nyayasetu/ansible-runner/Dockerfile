FROM google/cloud-sdk:slim

ENV HOME=/tmp \
    PYTHONUNBUFFERED=1 \
    ANSIBLE_NOCOLOR=1 \
    ANSIBLE_HOST_KEY_CHECKING=False

RUN apt-get update && apt-get install -y --no-install-recommends python3-pip openssh-client jq ca-certificates passwd awscli \
    && python3 -m pip install --no-cache-dir --break-system-packages ansible-core==2.18.6 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /srv/ansible
COPY deploy/nyayasetu/ansible-runner/server.py ./server.py
COPY deploy/nyayasetu/ansible-runner/update-type3-gcp.yml ./update-type3-gcp.yml
COPY deploy/nyayasetu/ansible-runner/update-firm.sh.j2 ./update-firm.sh.j2
COPY deploy/nyayasetu/ansible-runner/aws_ssm.py ./aws_ssm.py

RUN useradd --system --uid 10002 --home-dir /tmp --shell /usr/sbin/nologin ansible \
    && chown -R ansible:ansible /srv/ansible
USER ansible:ansible
CMD ["python3", "server.py"]
