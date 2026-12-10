terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

resource "random_pet" "events" {
  keepers = { version = "1" }
}

resource "random_pet" "api" {
  keepers = { version = "1" }

  lifecycle {
    create_before_destroy = true
  }
}
