provider "aws" {
  region              = var.region
  allowed_account_ids = [var.account_id]
}

data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"]
  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd/ubuntu-jammy-22.04-amd64-server-*"]
  }
  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

locals {
  name = "ns-${var.firm_id}"
  tags = { Application = "nyayasetu", FirmId = var.firm_id, Ownership = "customer" }
  startup = templatefile("${path.module}/scripts/startup.sh.tftpl", {
    firm_slug_b64          = base64encode(var.firm_slug)
    firm_name_b64          = base64encode(var.firm_name)
    admin_email_b64        = base64encode(var.admin_email)
    admin_name_b64         = base64encode(var.admin_name)
    git_repo_b64           = base64encode(var.git_repo)
    git_ref_b64            = base64encode(var.git_ref)
    letsencrypt_email_b64  = base64encode(var.letsencrypt_email)
    license_expires_on_b64 = base64encode(var.license_expires_on)
    license_seats          = var.license_seats
    monthly_ai_budget_inr  = var.monthly_ai_budget_inr
    public_ip              = var.create_firm_vm ? aws_eip.firm[0].public_ip : ""
    region                 = var.region
    secret_id              = aws_secretsmanager_secret.firm.arn
    managed_ai             = tostring(var.managed_ai)
    managed_google_project = var.managed_google_project
    google_wif_b64         = var.google_wif_b64
    customer_env           = tostring(var.customer_env)
    voice_enabled          = tostring(var.voice_enabled)
  })
}

resource "aws_secretsmanager_secret" "firm" {
  name                    = "${local.name}-base-env"
  recovery_window_in_days = 7
  tags                    = local.tags
  # An approved upload owns its description. Adopting it must not require UpdateSecret.
  lifecycle { ignore_changes = [description] }
}

resource "aws_iam_role" "vm" {
  name                 = "${local.name}-vm"
  permissions_boundary = var.approval_id == "" ? "arn:aws:iam::${var.account_id}:policy/NyayaSetuVmBoundary" : "arn:aws:iam::${var.account_id}:policy/NyayaSetuVmBoundary-${var.approval_id}"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy" "secret" {
  name = "read-firm-secret"
  role = aws_iam_role.vm.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = aws_secretsmanager_secret.firm.arn }]
  })
}

resource "aws_iam_instance_profile" "vm" {
  name = "${local.name}-vm"
  role = aws_iam_role.vm.name
  tags = local.tags
}

resource "aws_security_group" "web" {
  name   = "${local.name}-web"
  vpc_id = var.vpc_id
  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = local.tags
}

resource "aws_eip" "firm" {
  count  = var.create_firm_vm ? 1 : 0
  domain = "vpc"
  tags   = local.tags
}

resource "aws_instance" "firm" {
  count                       = var.create_firm_vm ? 1 : 0
  ami                         = data.aws_ami.ubuntu.id
  instance_type               = var.machine_type
  subnet_id                   = var.subnet_id
  associate_public_ip_address = true
  vpc_security_group_ids      = [aws_security_group.web.id]
  iam_instance_profile        = aws_iam_instance_profile.vm.name
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 2
  }
  root_block_device {
    volume_type           = "gp3"
    volume_size           = var.boot_disk_gb
    encrypted             = true
    delete_on_termination = true
  }
  user_data = local.startup
  lifecycle { ignore_changes = [user_data, ami] }
  depends_on = [aws_iam_role_policy.secret]
  tags       = merge(local.tags, { Name = local.name })
}

resource "aws_eip_association" "firm" {
  count         = var.create_firm_vm ? 1 : 0
  instance_id   = aws_instance.firm[0].id
  allocation_id = aws_eip.firm[0].id
}
