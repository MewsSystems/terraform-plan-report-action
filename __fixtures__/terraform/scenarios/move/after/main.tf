terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

moved {
  from = random_pet.vnet_old
  to   = random_pet.vnet
}

moved {
  from = random_pet.subnet_old
  to   = random_pet.subnet
}

resource "random_pet" "vnet" {}

resource "random_pet" "subnet" {}
