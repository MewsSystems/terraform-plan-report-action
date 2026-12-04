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
