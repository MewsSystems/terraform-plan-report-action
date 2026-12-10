resource "terraform_data" "cleanup" {
  triggers_replace = "1"

  provisioner "local-exec" {
    when    = destroy
    command = "true"
  }
}

resource "terraform_data" "hook" {
  triggers_replace = "1"

  provisioner "local-exec" {
    command = "true"
  }
}

resource "terraform_data" "plain" {
  triggers_replace = "1"
}

module "m" {
  source  = "./modules/m"
  trigger = "1"
}
