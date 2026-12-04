terraform {
  required_providers {
    local = { source = "hashicorp/local" }
    null  = { source = "hashicorp/null" }
    time  = { source = "hashicorp/time" }
  }
}

resource "local_file" "data" {
  filename = "${path.module}/data.txt"
  content  = "same"
}

resource "null_resource" "hook" {
  triggers = { version = "2" }
}

resource "terraform_data" "record" {
  triggers_replace = "2"
}

resource "time_sleep" "wait" {
  create_duration = "1s"
  triggers        = { version = "2" }
}
