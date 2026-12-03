// Prints "true" or "false" depending on whether the node this connects to
// is the current primary. Kept as its own file (rather than an inline
// --eval string) because Windows PowerShell can mangle quoting for
// arguments containing both parentheses and nested quotes.
const isPrimary = db.getSiblingDB("admin").hello().isWritablePrimary;
print(isPrimary);
