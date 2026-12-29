variable "account_id" { type = string }
variable "region" { type = string }
variable "vpc_id" { type = string }
variable "subnet_id" { type = string }
variable "machine_type" { type = string }
variable "boot_disk_gb" { type = number }
variable "firm_id" { type = string }
variable "firm_slug" { type = string }
variable "firm_name" { type = string }
variable "admin_email" { type = string }
variable "admin_name" { type = string }
variable "git_repo" { type = string }
variable "git_ref" { type = string }
variable "letsencrypt_email" { type = string }
variable "license_seats" { type = number }
variable "license_expires_on" { type = string }
variable "monthly_ai_budget_inr" { type = number }
variable "google_wif_b64" { type = string }
variable "create_firm_vm" {
  type    = bool
  default = false
}
variable "managed_ai" {
  type    = bool
  default = false
}
variable "customer_env" {
  type    = bool
  default = false
}
variable "voice_enabled" {
  type    = bool
  default = true
}
variable "approval_id" {
  type    = string
  default = ""
}
variable "managed_google_project" {
  type    = string
  default = ""
  validation {
    condition     = var.managed_google_project == "" || can(regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$", var.managed_google_project))
    error_message = "Use an authorized Google project ID."
  }
}
