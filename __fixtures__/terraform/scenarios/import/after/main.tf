import {
  to = terraform_data.existing
  id = "existing-id"
}

resource "terraform_data" "existing" {}

import {
  to = terraform_data.shared
  id = "shared-id"
}

resource "terraform_data" "shared" {}
