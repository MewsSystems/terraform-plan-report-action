terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

resource "terraform_data" "settings" {
  input = "v2"
}

resource "random_pet" "uploads" {}

resource "random_pet" "events" {
  keepers = { version = "2" }
}
