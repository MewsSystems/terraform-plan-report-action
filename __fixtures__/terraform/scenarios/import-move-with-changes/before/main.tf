terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

resource "random_pet" "old_name" {
  keepers = { version = "1" }
}
