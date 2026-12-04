terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

resource "random_does_not_exist" "oops" {}
