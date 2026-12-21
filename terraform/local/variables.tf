variable "kube_context" {
  description = "kubectl context of the local cluster"
  type        = string
  default     = "kind-clinic"
}

variable "namespace" {
  description = "Namespace for the clinic system"
  type        = string
  default     = "clinic"
}

variable "postgres_password" {
  type      = string
  sensitive = true
}

variable "mysql_password" {
  type      = string
  sensitive = true
}

variable "mysql_root_password" {
  type      = string
  sensitive = true
}