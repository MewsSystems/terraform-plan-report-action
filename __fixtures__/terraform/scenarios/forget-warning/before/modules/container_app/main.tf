resource "terraform_data" "update_keeper" {
  input = "keeper"
}

resource "terraform_data" "post_creation_update" {
  input = "post"
}
