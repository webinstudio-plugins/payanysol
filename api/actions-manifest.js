import { actionHeaders } from "../lib/action-headers.js";

export default function handler(req, res) {
  actionHeaders(res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(
    JSON.stringify({
      rules: [
        { pathPattern: "/", apiPath: "/api/actions/pay" },
        { pathPattern: "/api/actions/pay", apiPath: "/api/actions/pay" },
      ],
    })
  );
}
