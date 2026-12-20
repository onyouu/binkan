import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "빈칸 Binkan: AI가 아직 못 채운 곳",
  description:
    "검색어를 넣으면 6개 AI 답변 서비스가 그 주제에서 얼마나 엇갈리는지, 근거 출처가 얼마나 빈약한지 보여 줍니다. GenRank.com 데이터 기반 자체 분석.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
