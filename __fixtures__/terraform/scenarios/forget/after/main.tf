terraform {
  required_providers {
    random = { source = "hashicorp/random" }
  }
}

removed {
  from = random_pet.orphan

  lifecycle {
    destroy = false
  }
}
