variable "project_uuid" {
  type        = string
  description = "UUID del proyecto GiveOS en Coolify"
}

variable "environment_name" {
  type        = string
  description = "Nombre del entorno en Coolify (staging / production)"
}

variable "server_uuid" {
  type        = string
  description = "UUID del servidor de Coolify donde se desplegará la aplicación"
}

variable "app_name" {
  type        = string
  description = "Nombre de la aplicación en Coolify"
  default     = "giveos-web"
}

variable "app_domain" {
  type        = string
  description = "Dominio o subdominio público asignado (ej. staging.giveo.net o giveo.net)"
}

variable "git_repository" {
  type        = string
  description = "Repositorio Git de la aplicación (formato Org/Repo)"
  default     = "Fludeo/GiveOS"
}

variable "github_app_uuid" {
  type        = string
  description = "UUID de la GitHub App para Fludeo en Coolify"
  default     = "y0ws0cww48swog8848kw8o4w"
}

variable "git_branch" {
  type        = string
  description = "Rama a desplegar"
  default     = "main"
}

variable "build_pack" {
  type        = string
  description = "Buildpack a utilizar (dockerfile o nixpacks)"
  default     = "dockerfile"
}

variable "ports_exposes" {
  type        = string
  description = "Puertos expuestos del contenedor"
  default     = "3000"
}

variable "database_url" {
  type        = string
  description = "Cadena de conexión a PostgreSQL de la instancia compartida"
  sensitive   = true
}

variable "instant_deploy" {
  type        = bool
  description = "Disparar despliegue inmediato al aprovisionar"
  default     = true
}

variable "force_domain_override" {
  type        = bool
  description = "Forzar sobreescritura de dominio en caso de conflicto"
  default     = false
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
  description = "Proveedor de WhatsApp (zernio o baileys)"
  default     = "zernio"
}

variable "zernio_api_key" {
  type        = string
  description = "API key de Zernio"
  sensitive   = true
  default     = ""
}

variable "zernio_webhook_secret" {
  type        = string
  description = "Secret HMAC-SHA256 del webhook de Zernio"
  sensitive   = true
  default     = ""
}

variable "enable_chat_test" {
  type        = bool
  description = "Habilitar el simulador /chat-test"
  default     = false
}

variable "vapid_public_key" {
  type        = string
  description = "Clave pública VAPID para Web Push"
  default     = ""
}

variable "vapid_private_key" {
  type        = string
  description = "Clave privada VAPID para Web Push"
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
  description = "Email único del SuperAdmin de plataforma"
  default     = "medinaleandron@gmail.com"
}

variable "superadmin_bootstrap_password" {
  type        = string
  description = "Contraseña inicial para crear el SuperAdmin si no existe"
  sensitive   = true
  default     = ""
}

variable "mercadopago_access_token" {
  type        = string
  description = "Access Token de Mercado Pago del dueño del SaaS"
  sensitive   = true
  default     = ""
}

variable "mercadopago_webhook_secret" {
  type        = string
  description = "Secret HMAC-SHA256 del webhook de Mercado Pago"
  sensitive   = true
  default     = ""
}
