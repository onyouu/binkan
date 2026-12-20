import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "빈칸 Binkan: AI가 아직 못 채운 곳",
  description:
    "주제, 지역, 브랜드를 넣으면 6개 AI 답변 서비스가 얼마나 엇갈리는지, 근거 출처가 얼마나 빈약한지 진단해요. 출처: GenRank.com, GenRank 데이터 기반 자체 분석.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/moonspam/NanumSquareRound@1.0/nanumsquareround.min.css"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
