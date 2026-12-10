resource "terraform_data" "main" {
  input = { tags = {} }
}

check "owner_tag_required" {
  assert {
    condition     = try(terraform_data.main.output.tags["owner"], "") != ""
    error_message = "Resource terraform_data.main is missing required tag: owner."
  }
}

check "environment_tag_required" {
  assert {
    condition     = try(terraform_data.main.output.tags["environment"], "") != ""
    error_message = "Resource terraform_data.main is missing required tag: environment."
  }
}
