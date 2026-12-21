// API가 한도에 걸린 상황을 흉내 내는 작은 서버. 모든 요청에 429 QUOTA_EXCEEDED를 돌려준다.
import http from "node:http";

const port = Number(process.env.MOCK_PORT ?? 4010);
http
  .createServer((_req, res) => {
    res.writeHead(429, { "content-type": "application/json", "retry-after": "60" });
    res.end(JSON.stringify({ error: "quota exceeded", code: "QUOTA_EXCEEDED" }));
  })
  .listen(port, () => console.log(`mock api on ${port}`));
