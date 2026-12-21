module "staging_app" {
  source = "../modules/giveos"

  project_uuid     = var.project_uuid
  environment_name = "staging"
  server_uuid      = var.server_uuid

  app_name        = "giveos-staging"
  app_domain      = var.app_domain
  git_repository  = var.git_repository
  git_branch      = var.git_branch
  github_app_uuid = var.github_app_uuid
  build_pack      = var.build_pack
  ports_exposes   = "3000"

  database_url          = "postgres://${var.shared_db_user}:${var.shared_db_password}@${var.shared_db_host}:5432/${var.shared_db_name}"
  instant_deploy        = true
  force_domain_override = false

  ai_provider    = var.ai_provider
  gemini_api_key = var.gemini_api_key
  gemini_model   = var.gemini_model

  whatsapp_provider     = var.whatsapp_provider
  zernio_api_key        = var.zernio_api_key
  zernio_webhook_secret = var.zernio_webhook_secret
  enable_chat_test      = var.enable_chat_test

  vapid_public_key  = var.vapid_public_key
  vapid_private_key = var.vapid_private_key
  vapid_subject     = var.vapid_subject

  superadmin_email              = var.superadmin_email
  superadmin_bootstrap_password = var.superadmin_bootstrap_password
  mercadopago_access_token      = var.mercadopago_access_token
  mercadopago_webhook_secret    = var.mercadopago_webhook_secret
}
