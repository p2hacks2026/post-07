import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export const metadata: Metadata = {
  title: "プライバシーポリシー | ROUTE",
  description: "ROUTE（学内ハッカソンデモアプリ）のプライバシーポリシー",
};

const COLLECTED_INFO_ROWS = [
  {
    info: "アカウント情報",
    detail: "Googleアカウントのメールアドレス、表示名、アイコン画像",
    timing: "Googleでログインするとき",
  },
  {
    info: "プロフィール",
    detail: "画面に表示する表示名（ニックネーム）、アイコン画像",
    timing: "はじめるとき・設定を変更するとき",
  },
  {
    info: "投稿",
    detail: "写真、メモ（一言）、投稿した日時",
    timing: "投稿するとき",
  },
  {
    info: "位置情報",
    detail: "投稿した場所の緯度・経度、地図表示用の現在地",
    timing: "ブラウザで位置情報を許可しているとき・投稿するとき",
  },
  {
    info: "公開範囲",
    detail: "マイルームのみ、グループ、全世界公開の選択内容（複数選択可）",
    timing: "投稿するとき",
  },
  {
    info: "グループ所属",
    detail: "作成・参加したグループと所属メンバーの情報",
    timing: "グループを作成・参加するとき",
  },
  {
    info: "アクセス記録",
    detail: "接続した日時など。ホスティングサービスのVercelが記録します",
    timing: "利用中",
  },
] as const;

const VISIBILITY_SCOPE_ROWS = [
  {
    scope: "マイルームのみ",
    audience: "投稿した本人だけ",
  },
  {
    scope: "グループ",
    audience: "投稿した本人と、同じグループに参加しているメンバー",
  },
  {
    scope: "全世界公開",
    audience: "ログインしないゲストを含む、誰でも",
  },
] as const;

export default function PrivacyPolicyPage() {
  return (
    <div className="h-dvh w-full overflow-y-auto bg-zinc-100 text-zinc-900">
      <div className="mx-auto flex min-h-full w-full max-w-2xl items-start justify-center p-4 py-8">
        <main className="w-full overflow-hidden rounded-3xl border border-zinc-200/80 bg-white shadow-xl">
          <div className="flex items-center gap-3 border-b border-zinc-100 px-6 py-5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-orange text-base font-black text-white">
              !
            </span>
            <div>
              <h1 className="text-base font-extrabold text-zinc-900">
                プライバシーポリシー
              </h1>
              <p className="text-xs text-zinc-500">
                ROUTE（気づき共有フィールドワークマップ）
              </p>
            </div>
          </div>

          <div className="space-y-7 p-6 text-sm leading-relaxed text-zinc-700">
            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-900">はじめに</h2>
              <p>
                ROUTE（以下「本アプリ」）は、学内ハッカソン用のデモとして作ったWebアプリです。このポリシーは、本アプリが取り扱う情報と、その使い方を説明します。デモ期間だけ動かす簡易版で、一般に公開するときは作り直します。
              </p>
              <ul className="list-disc space-y-1 pl-5 text-xs sm:text-sm">
                <li>運営：post-07_💪🏻⭐🐶(げんきなほしのげん)</li>
                <li>
                  公開URL：
                  <a
                    href="https://post-07.vercel.app/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-brand-orange underline underline-offset-2 hover:text-brand-orange-hover break-all"
                  >
                    https://post-07.vercel.app/
                  </a>
                </li>
                <li>制定日：2026年12月12日</li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-900">取得する情報</h2>
              <p>本アプリが取得するのは、次の情報です。</p>
              <div className="overflow-x-auto rounded-2xl border border-zinc-200">
                <table className="w-full border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-900">
                      <th className="px-3.5 py-2.5 font-bold whitespace-nowrap">
                        情報
                      </th>
                      <th className="px-3.5 py-2.5 font-bold">内容</th>
                      <th className="px-3.5 py-2.5 font-bold">取得するとき</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {COLLECTED_INFO_ROWS.map((row) => (
                      <tr key={row.info} className="align-top">
                        <td className="px-3.5 py-2.5 font-semibold text-zinc-900 whitespace-nowrap">
                          {row.info}
                        </td>
                        <td className="px-3.5 py-2.5">{row.detail}</td>
                        <td className="px-3.5 py-2.5">{row.timing}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                住所や電話番号は取得しません。ログインにはGoogleアカウント（Google
                OAuth / Supabase
                Auth）を利用します。初回の表示名にはGoogleアカウントの登録名が自動設定されますが、アプリ内のプロフィール設定からいつでもニックネームに変更できます。
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-900">利用目的</h2>
              <p>取得した情報は、次の目的だけに使います。</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>地図の上に、投稿を「！」として表示するため</li>
                <li>
                  公開範囲やグループの設定に合わせて、見せる相手を切り替えるため
                </li>
                <li>ログイン状態の維持や、プロフィール・投稿者を表示するため</li>
                <li>デモの動作を確認し、不具合を直すため</li>
              </ul>
              <p>
                広告には使いません。他の目的で使うことも、売ることもありません。
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-900">
                写真と位置情報の扱い
              </h2>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <span className="font-semibold text-zinc-900">写真</span>
                  ：人の顔、ナンバープレート、自宅が分かるものは撮らないでください。
                </li>
                <li>
                  <span className="font-semibold text-zinc-900">位置情報</span>
                  ：現在地の表示や、投稿した場所の緯度・経度に地図上の「！」を置くためだけに使います。端末の位置情報は、ブラウザで許可したときだけ使います。
                </li>
                <li>
                  <span className="font-semibold text-zinc-900">
                    写真に含まれる撮影場所の情報（EXIF）
                  </span>
                  ：アップロード前にアプリ内で画像を再生成（WebP等へ変換）する過程で、写真ファイルに含まれる撮影場所や端末情報などのメタデータは自動的に削除されます。
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-900">
                公開範囲と表示される相手
              </h2>
              <p>
                投稿の写真・メモ・場所は、投稿のときに選んだ公開範囲の相手に表示されます。公開範囲は、投稿のたびに変えられます（全世界公開と複数のグループを同時に選ぶこともできます）。
              </p>
              <div className="overflow-x-auto rounded-2xl border border-zinc-200">
                <table className="w-full border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-900">
                      <th className="px-3.5 py-2.5 font-bold whitespace-nowrap">
                        公開範囲
                      </th>
                      <th className="px-3.5 py-2.5 font-bold">見られる人</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {VISIBILITY_SCOPE_ROWS.map((row) => (
                      <tr key={row.scope} className="align-top">
                        <td className="px-3.5 py-2.5 font-semibold text-zinc-900 whitespace-nowrap">
                          {row.scope}
                        </td>
                        <td className="px-3.5 py-2.5">{row.audience}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                全世界公開の投稿は、見た人に保存されたり、他の場所に転載されたりする可能性があります。自宅や通っている場所が分かる投稿は、全世界公開にしないでください。
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-900">
                保存期間と削除
              </h2>
              <p>
                投稿データおよびアカウント情報は、デモの期間中保存されます。デモ終了後の2026年12月20日に、運営がすべてのデータを削除します。
              </p>
              <p>
                自分の投稿は投稿詳細画面の「削除」ボタンから、アカウントおよび全投稿データはアプリ内の「アカウント＆プロフィール設定」画面にある「アカウントを削除」から、いつでもご自身で削除できます。
              </p>
              <p>
                運営による削除が必要な場合は、下の連絡先に知らせてください。運営が確認して削除します。
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-900">
                第三者への提供と外部サービス
              </h2>
              <p>
                法令に基づく場合を除き、本人の同意なく、取得した情報を第三者に提供しません。
              </p>
              <p>
                本アプリは、次の外部サービスの上で動いています。これらのサービスにも、投稿や接続の情報が保存・処理されます。
              </p>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <span className="font-semibold text-zinc-900">Vercel</span>
                  ：本アプリの公開（ホスティング）およびアクセス記録の保存に使っています。
                </li>
                <li>
                  <span className="font-semibold text-zinc-900">Supabase</span>
                  ：Googleログイン認証、データベース（プロフィール・投稿・グループ）、写真・アイコン画像の保存に使っています。
                </li>
                <li>
                  <span className="font-semibold text-zinc-900">
                    OpenFreeMap
                  </span>
                  ：地図タイルの表示に使っています。
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-900">
                安全管理と禁止事項
              </h2>
              <p>
                運営チームのメンバーだけが、アクセス権限を制限した管理画面からデータを管理します。
              </p>
              <p>次の投稿はしないでください。</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>他の人の顔や、個人が分かる情報が写った写真</li>
                <li>他の人が撮った写真や、著作物の無断の投稿</li>
                <li>悪口や、人を傷つける言葉</li>
                <li>自宅や、特定の人の居場所が分かる投稿</li>
              </ul>
              <p>運営は、これらの投稿を見つけたら、削除することがあります。</p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-zinc-900">
                お問い合わせ・改定
              </h2>
              <p>
                投稿の削除や、このポリシーについての質問は、次の連絡先に知らせてください。
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  連絡先：
                  <a
                    href="mailto:b1022145@fun.ac.jp"
                    className="text-brand-orange underline underline-offset-2 hover:text-brand-orange-hover"
                  >
                    b1022145@fun.ac.jp
                  </a>
                </li>
              </ul>
              <p>
                このポリシーは、必要に応じて改定し、このページで知らせます。
              </p>
            </section>

            <div className="border-t border-zinc-100 pt-4">
              <Link
                href="/"
                className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-zinc-200 py-2.5 text-xs font-semibold text-zinc-600 transition hover:bg-zinc-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>マップに戻る</span>
              </Link>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
