terraform {
  required_providers {
    null   = { source = "hashicorp/null" }
    random = { source = "hashicorp/random" }
  }
}

resource "random_pet" "events" {}

resource "random_pet" "dlq" {}

data "null_data_source" "events" {
  inputs = { name = "events" }
}

data "null_data_source" "dlq" {
  inputs = { name = "dlq" }
}
