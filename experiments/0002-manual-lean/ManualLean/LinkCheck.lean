import ManualLean.LanguageAndMistakes
import ManualLean.Notes.CharityPrinciple

/-!
# リンク先の存在確認

リンクは名前で持つので、各ノートのファイルではリンク先の存在を確かめない（相互リンクのため）。
ここで全ノートを import し、リンク先の名前を1つずつ参照する。リンク先が消えたり名前が
変わったりすると、ここがエラーになる。この一覧はエディタが本文中のリンクから機械的に生成する。
-/

example := @LanguageAndMistakes.note   -- CharityPrinciple.note から
example := @CharityPrinciple.note      -- LanguageAndMistakes.Charitable, u_charity から
