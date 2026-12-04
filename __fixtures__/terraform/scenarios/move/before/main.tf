terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

resource "random_pet" "vnet_old" {}

resource "random_pet" "subnet_old" {}
