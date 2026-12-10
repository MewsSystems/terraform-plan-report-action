terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

resource "random_pet" "main" {}

resource "random_pet" "api" {}
