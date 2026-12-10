terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

resource "terraform_data" "settings" {
  input = "v2"
}

resource "random_pet" "uploads" {}

resource "random_pet" "api" {}

resource "random_pet" "events" {
  keepers = { version = "2" }
}

resource "random_pet" "worker" {
  keepers = { version = "2" }

  lifecycle {
    create_before_destroy = true
  }
}

removed {
  from = random_pet.orphan

  lifecycle {
    destroy = false
  }
}

moved {
  from = random_pet.old_name
  to   = random_pet.new_name
}

resource "random_pet" "new_name" {}

import {
  to = terraform_data.existing
  id = "existing-id"
}

resource "terraform_data" "existing" {}
