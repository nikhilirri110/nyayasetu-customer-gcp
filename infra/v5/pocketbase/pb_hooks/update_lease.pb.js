// All runners use the same PocketBase writer. No cloud calls inside the transaction.
routerAdd("POST", "/api/nyayasetu/update-lease", (e) => {
  const body = e.requestInfo().body
  if (!/^[a-z0-9]{15}$/.test(body.id) || !/^[a-f0-9]{32}$/.test(body.owner)) {
    return e.json(400, {error: "invalid_lease"})
  }
  let result = {changed: false}
  $app.runInTransaction((tx) => {
    const job = tx.findRecordById("ns_update_targets", body.id)
    const status = job.getString("status")
    const firmId = job.getString("firm_id")
    const now = Date.now()
    const stamp = new Date(now).toISOString()
    const expired = (key) => !(Date.parse(job.getString(key).replace(" ", "T")) > now)
    const finish = (state, error) => {
      job.set("status", state)
      job.set("last_error", error)
      job.set("lease_expires", "")
      job.set("lease_owner", "")
      job.set("finished_at", stamp)
      tx.save(job)
      result = {changed: true, status: state}
    }
    if (body.action === "reap") {
      if (status === "running" && expired("lease_expires")) {
        finish("failed", "update_lease_expired_review_vm")
      } else if ((status === "pending" || status === "approved") && expired("expires")) {
        finish("expired", "")
      }
      return
    }
    if (body.action === "claim") {
      if (status !== "approved") return
      if (expired("expires")) return finish("expired", "")
      const attempts = job.getInt("attempt")
      if (attempts >= 3) return finish("failed", "update_attempt_limit")
      if (!firmId || job.getString("firm") !== firmId) return finish("failed", "invalid_update_target")
      const active = tx.findRecordsByFilter("ns_update_targets",
        "firm_id = {:firm} && status = 'running'", "", 1, 0, {firm: firmId})
      if (active.length) return
      job.set("lease_owner", body.owner)
      job.set("lease_expires", new Date(now + 7200000).toISOString())
      job.set("attempt", attempts + 1)
      job.set("status", "running")
      job.set("last_error", "")
      job.set("started_at", stamp)
      job.set("finished_at", "")
      tx.save(job)
      result = {changed: true, status: "running", firm_id: firmId}
      return
    }
    if (status !== "running" || job.getString("lease_owner") !== body.owner || expired("lease_expires")) return
    if (body.action === "fail") {
      return finish("failed", /^[a-z_]{1,100}$/.test(body.error) ? body.error : "ansible_update_failed")
    }
    if (body.action !== "complete") return
    const firm = tx.findRecordById("ns_firms", firmId)
    const version = firm.getString("version")
    const release = job.getString("release_sha")
    if (version !== job.getString("previous_version") && version !== release) {
      return finish("failed", "update_version_changed")
    }
    if (version !== release) {
      firm.set("previous_version", version)
      firm.set("version", release)
      tx.save(firm)
    }
    finish("succeeded", "")
  })
  return e.json(200, result)
}, $apis.requireSuperuserAuth())
