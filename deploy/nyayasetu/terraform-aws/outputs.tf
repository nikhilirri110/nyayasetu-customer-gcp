output "instance_name" {
  value = var.create_firm_vm ? aws_instance.firm[0].id : null
}
output "external_ip" {
  value = var.create_firm_vm ? aws_eip.firm[0].public_ip : null
}
output "firm_url" {
  value = var.create_firm_vm ? "https://${var.firm_slug}.${replace(aws_eip.firm[0].public_ip, ".", "-")}.sslip.io" : null
}
