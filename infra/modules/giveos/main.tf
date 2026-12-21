resource "coolify_environment" "custom_env" {
  count        = var.environment_name != "production" ? 1 : 0
  project_uuid = var.project_uuid
  name         = var.environment_name
}

resource "random_password" "better_auth_secret" {
  length  = 36
  special = false
}

locals {
  domain_url = startswith(var.app_domain, "http") ? var.app_domain : "https://${var.app_domain}"
}

resource "coolify_application_github_app" "web" {
  name             = var.app_name
  project_uuid     = var.project_uuid
  server_uuid      = var.server_uuid
  environment_name = var.environment_name

  git_repository  = var.git_repository
  git_branch      = var.git_branch
  github_app_uuid = var.github_app_uuid

  build_pack     = var.build_pack
  ports_exposes  = var.ports_exposes
  domains        = local.domain_url

  health_check_enabled       = true
  health_check_path          = "/health-check"
  health_check_method        = "GET"
  health_check_return_code   = 200
  health_check_response_text = "OK"
  health_check_interval      = 15
  health_check_timeout       = 15
  health_check_start_period  = 60
  health_check_retries       = 15

  instant_deploy        = var.instant_deploy
  force_domain_override = var.force_domain_override

  depends_on = [coolify_environment.custom_env]

  lifecycle {
    ignore_changes = [health_check_response_text]
  }
}

resource "coolify_envs_bulk" "envs" {
  resource_type = "application"
  resource_uuid = coolify_application_github_app.web.uuid
  variables = merge(
    {
      NODE_ENV          = var.environment_name == "staging" ? "staging" : "production"
      PORT              = var.ports_exposes
      DATABASE_URL      = var.database_url
      BETTER_AUTH_SECRET = random_password.better_auth_secret.result
      ORIGIN            = local.domain_url
      BETTER_AUTH_URL   = local.domain_url
      AI_PROVIDER       = var.ai_provider
      GEMINI_MODEL      = var.gemini_model
      WHATSAPP_PROVIDER = var.whatsapp_provider
      ENABLE_CHAT_TEST  = var.enable_chat_test ? "true" : "false"
    },
    var.gemini_api_key != "" ? { GEMINI_API_KEY = var.gemini_api_key } : {},
    var.zernio_api_key != "" ? { ZERNIO_API_KEY = var.zernio_api_key } : {},
    var.zernio_webhook_secret != "" ? { ZERNIO_WEBHOOK_SECRET = var.zernio_webhook_secret } : {},
    var.vapid_public_key != "" ? { VAPID_PUBLIC_KEY = var.vapid_public_key } : {},
    var.vapid_private_key != "" ? { VAPID_PRIVATE_KEY = var.vapid_private_key } : {},
    var.vapid_subject != "" ? { VAPID_SUBJECT = var.vapid_subject } : {},
    var.superadmin_email != "" ? { SUPERADMIN_EMAIL = var.superadmin_email } : {},
    var.superadmin_bootstrap_password != "" ? { SUPERADMIN_BOOTSTRAP_PASSWORD = var.superadmin_bootstrap_password } : {},
    var.mercadopago_access_token != "" ? { MERCADOPAGO_ACCESS_TOKEN = var.mercadopago_access_token } : {},
    var.mercadopago_webhook_secret != "" ? { MERCADOPAGO_WEBHOOK_SECRET = var.mercadopago_webhook_secret } : {}
  )
}
