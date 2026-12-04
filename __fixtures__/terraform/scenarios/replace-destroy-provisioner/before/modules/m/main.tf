variable "trigger" {
  type = string
}

resource "terraform_data" "this" {
  triggers_replace = var.trigger
}
