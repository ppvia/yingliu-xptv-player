import type { Metadata } from "next";
import "./globals.css";
import "./player-ui.css";

export const metadata: Metadata = {
  title: "映流 - 热门短剧免费在线观看",
  description: "映流短剧播放器：野果短剧、黄果短剧热门剧集免费在线观看，打开即看，全集连播，支持搜索、分类和断点续看。",
  other: {
    "codex-preview": "development",
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
