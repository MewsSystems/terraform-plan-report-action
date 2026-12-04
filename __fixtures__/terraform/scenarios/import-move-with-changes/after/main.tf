terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

moved {
  from = random_pet.old_name
  to   = random_pet.new_name
}

resource "random_pet" "new_name" {
  keepers = { version = "2" }
}

import {
  to = terraform_data.adopted
  id = "adopted-id"
}

resource "terraform_data" "adopted" {
  input = "configured"
}

import {
  to = terraform_data.recreated
  id = "recreated-id"
}

resource "terraform_data" "recreated" {
  triggers_replace = "configured"
}
