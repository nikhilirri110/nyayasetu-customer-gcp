output "instance_name" {
  value = var.create_firm_vm ? google_compute_instance.firm[0].name : null
}
output "zone" {
  value = var.create_firm_vm ? google_compute_instance.firm[0].zone : null
}
output "external_ip" {
  value = var.create_firm_vm ? google_compute_instance.firm[0].network_interface[0].access_config[0].nat_ip : null
}
output "firm_url" {
  value = var.create_firm_vm ? "https://${var.firm_slug}.${replace(google_compute_instance.firm[0].network_interface[0].access_config[0].nat_ip, ".", "-")}.sslip.io" : null
}
output "startup_log_command" {
  value = var.create_firm_vm ? "gcloud compute ssh ${google_compute_instance.firm[0].name} --project ${var.project_id} --zone ${var.zone} --tunnel-through-iap --command='sudo tail -n 150 /var/log/nyayasetu-startup.log'" : null
}
