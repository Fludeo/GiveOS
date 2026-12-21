variable "coolify_endpoint" {
  type        = string
  description = "URL base de la API de Coolify (ej. https://coolify.fludeo.dev)"
  default     = "https://coolify.fludeo.dev"
}

variable "coolify_token" {
  type        = string
  description = "Token de API Bearer de Coolify"
  sensitive   = true
}

variable "project_uuid" {
  type        = string
  description = "UUID del proyecto GiveOS en Coolify"
  default     = "9uhbzx40dcbouy0duislxnm9"
}

variable "server_uuid" {
  type        = string
  description = "UUID del servidor de Coolify donde se desplegará Staging"
  default     = "ico40sgwswocc8sccwkc804o"
}

variable "github_app_uuid" {
  type        = string
  description = "UUID de la GitHub App para Fludeo"
  default     = "y0ws0cww48swog8848kw8o4w"
}

variable "app_domain" {
  type        = string
  description = "Dominio público de staging (ej. staging.giveo.net)"
  default     = "staging.giveo.net"
}

variable "git_repository" {
  type        = string
  description = "Repositorio Git (formato Org/Repo)"
  default     = "Fludeo/GiveOS"
}

variable "git_branch" {
  type        = string
  description = "Rama a desplegar en staging"
  default     = "staging"
}

variable "build_pack" {
  type        = string
  description = "Buildpack a utilizar (dockerfile o nixpacks)"
  default     = "dockerfile"
}

variable "shared_db_host" {
  type        = string
  description = "Host interno de la DB Postgres compartida de staging"
  default     = "xkkc48ws40wsks4wcs8o0wgk"
}

variable "shared_db_user" {
  type        = string
  description = "Usuario de la DB Postgres"
  default     = "postgres"
}

variable "shared_db_password" {
  type        = string
  description = "Contraseña de la DB Postgres compartida"
  sensitive   = true
  default     = "QtwvaMipCBrp8qxKB3ZRIhxh61TAuI69KV7pN2qJEKURsfNqckkobWmqVzWA9GcV"
}

variable "shared_db_name" {
  type        = string
  description = "Nombre de la base de datos dentro de la instancia compartida"
  default     = "giveos_db_staging"
}

variable "ai_provider" {
  type        = string
  description = "Proveedor de IA para el asistente (gemini u ollama)"
  default     = "gemini"
}

variable "gemini_api_key" {
  type        = string
  description = "API key de Google Gemini"
  sensitive   = true
  default     = ""
}

variable "gemini_model" {
  type        = string
  description = "Modelo de Gemini a utilizar"
  default     = "gemini-2.5-flash"
}

variable "whatsapp_provider" {
  type        = string
  description = "Proveedor de WhatsApp en staging (zernio o baileys)"
  default     = "zernio"
}

variable "zernio_api_key" {
  type        = string
  description = "API key de Zernio para staging"
  sensitive   = true
  default     = ""
}

variable "zernio_webhook_secret" {
  type        = string
  description = "Secret HMAC-SHA256 del webhook de Zernio en staging"
  sensitive   = true
  default     = ""
}

variable "enable_chat_test" {
  type        = bool
  description = "Habilitar /chat-test en staging"
  default     = true
}

variable "vapid_public_key" {
  type        = string
  description = "Clave pública VAPID para Web Push en staging"
  default     = ""
}

variable "vapid_private_key" {
  type        = string
  description = "Clave privada VAPID para Web Push en staging"
  sensitive   = true
  default     = ""
}

variable "vapid_subject" {
  type        = string
  description = "Contacto VAPID (mailto:...)"
  default     = "mailto:hola@giveo.net"
}

variable "superadmin_email" {
  type        = string
  description = "Email único del SuperAdmin en staging"
  default     = "medinaleandron@gmail.com"
}

variable "superadmin_bootstrap_password" {
  type        = string
  description = "Contraseña inicial para crear el SuperAdmin en staging"
  sensitive   = true
  default     = ""
}

variable "mercadopago_access_token" {
  type        = string
  description = "Access Token de Mercado Pago para staging"
  sensitive   = true
  default     = ""
}

variable "mercadopago_webhook_secret" {
  type        = string
  description = "Secret de webhooks de Mercado Pago para staging"
  sensitive   = true
  default     = ""
}
