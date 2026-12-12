export function actionHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Blockchain-Ids, X-Action-Version");
  res.setHeader("Access-Control-Expose-Headers", "X-Blockchain-Ids, X-Action-Version");
  res.setHeader("X-Blockchain-Ids", "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp");
  res.setHeader("X-Action-Version", "2.4");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
}
