terraform {
  required_version = ">= 1.6"
  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.35"
    }
  }
}

provider "kubernetes" {
  config_path    = "~/.kube/config"
  config_context = var.kube_context
}

resource "kubernetes_namespace_v1" "clinic" {
  metadata {
    name = var.namespace
  }
}

resource "kubernetes_config_map_v1" "clinic" {
  metadata {
    name      = "clinic-config"
    namespace = kubernetes_namespace_v1.clinic.metadata[0].name
  }

  data = {
    POSTGRES_HOST      = "postgres"
    POSTGRES_PORT      = "5432"
    POSTGRES_DB        = "doctors_db"
    POSTGRES_USER      = "doctor_user"
    MYSQL_HOST         = "mysql"
    MYSQL_PORT         = "3306"
    MYSQL_DATABASE     = "appointments_db"
    MYSQL_USER         = "appointment_user"
    DOCTOR_SERVICE_URL = "http://doctor-service:8000"
  }
}

resource "kubernetes_secret_v1" "clinic" {
  metadata {
    name      = "clinic-secret"
    namespace = kubernetes_namespace_v1.clinic.metadata[0].name
  }

  data = {
    POSTGRES_PASSWORD   = var.postgres_password
    MYSQL_PASSWORD      = var.mysql_password
    MYSQL_ROOT_PASSWORD = var.mysql_root_password
  }
}