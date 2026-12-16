# Test fixtures

**Synthetic data only.** These files mimic the column layout of real Chase and Amex CSV
exports (headers from the product owner; layout details from the banks' documented
formats). `wells-fargo.csv` follows Wells Fargo's headerless “Comma delimited” download:
date, amount, `*`, a blank, description. Every merchant, amount, date and ID is made up. Never commit a real statement.
