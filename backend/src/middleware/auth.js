export function requireAdminKey(req, res, next) {
  const expected = process.env.ADMIN_API_KEY || "change-this-admin-key";
  const provided = req.headers["x-admin-key"];
  if (!provided || provided !== expected) {
    return res.status(401).json({ error: "Unauthorized admin key" });
  }
  return next();
}
