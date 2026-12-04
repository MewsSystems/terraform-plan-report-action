terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

resource "terraform_data" "settings" {
  input = "v1"
}

resource "random_pet" "legacy" {}

resource "random_pet" "events" {
  keepers = { version = "1" }
}

resource "random_pet" "worker" {
  keepers = { version = "1" }

  lifecycle {
    create_before_destroy = true
  }
}

resource "random_pet" "orphan" {}

resource "random_pet" "old_name" {}
