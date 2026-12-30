// The proxy starts before the app. Its progress header is a display hint only.
// Never let it authorize readiness or forward arbitrary headers to PocketBase.
const stages = ['docker','proxy','checkout','build','image_app','image_engine','image_voice',
  'image_pocketbase','image_provisioner','provision','containers','admin','ai_check','voice_check','finished'];

export function awsProgress(url, signal, onPhase, requireStartup, request = fetch) {
  let last = -1;
  async function report(stage) {
    const index = stages.indexOf(stage);
    if (index <= last) return;
    await onPhase('readiness', stage);
    last = index;
  }
  return {
    intervalMs: 3000,
    async progress() {
      if (signal?.aborted || last >= stages.indexOf('admin')) return;
      let stage;
      try {
        const timeout = AbortSignal.timeout(2500);
        const response = await request(url + '/ping', {
          redirect: 'error', method: 'HEAD', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (!response.ok) return;
        stage = response.headers.get('x-ns-stage');
      } catch { return; } // Older VMs and pending TLS certificates have no progress endpoint.
      if (!signal?.aborted && stage !== 'finished') await report(stage);
    },
    awsStage: requireStartup ? async stage => {
      if (stage === 'ai_failed') throw new Error('aws_ai_failed');
      if (stage === 'failed') throw new Error('aws_startup_failed');
      await report(stage);
      return stage === 'finished';
    } : undefined,
  };
}
