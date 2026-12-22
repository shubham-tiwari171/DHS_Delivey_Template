export function requireAdmin(req, res, next) {
  const expectedKey = process.env.ADMIN_API_KEY || "change-this-admin-key";
  const apiKey = req.header("x-admin-key");
  if (!apiKey || apiKey !== expectedKey) {
    return res.status(401).json({ error: "Unauthorized admin access" });
  }
  req.role = "ADMIN";
  next();
}
