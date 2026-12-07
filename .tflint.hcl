# The only Terraform here is the fixture sources under __fixtures__/terraform:
# minimal configurations that exist to produce a specific plan.
plugin "terraform" {
  enabled = true
  preset  = "recommended"
}

rule "terraform_required_version" {
  enabled = false
}

rule "terraform_required_providers" {
  enabled = false
}

rule "terraform_unused_declarations" {
  enabled = false
}
