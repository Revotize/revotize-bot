FROM ghcr.io/milind-soni/openmausbot:v0.1.195
USER root
RUN npm install -g @anthropic-ai/claude-code @openai/codex --no-audit --no-fund && rm -rf /root/.npm
RUN rm -rf /app/dist /app/dist-server
ADD artifacts.tgz /app/
COPY NOTICE LICENSE /app/
RUN chown -R maus:maus /app/dist /app/dist-server
USER maus
