import { UserCheck } from "lucide-react";
import { useState } from "react";
import type { AgUiCard, CardAction } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

export function ProfileSetupCard({ card, onAction }: Props) {
  const [name, setName] = useState(String(card.payload.name ?? ""));
  const [department, setDepartment] = useState(String(card.payload.department ?? ""));
  const [title, setTitle] = useState(String(card.payload.title ?? ""));
  const [buyerName, setBuyerName] = useState(String(card.payload.buyerName ?? ""));
  const [buyerTaxId, setBuyerTaxId] = useState(String(card.payload.buyerTaxId ?? ""));
  const [homeCity, setHomeCity] = useState(String(card.payload.homeCity ?? ""));
  const [projectMappings, setProjectMappings] = useState(
    String(card.payload.projectMappings ?? ""),
  );

  const inputCls =
    "w-full rounded-xl border border-black/[0.09] bg-[#f5f5f7]/75 px-3 py-2 text-[12px] text-[#1d1d1f] outline-none placeholder:text-[#86868b] focus:border-[#0071e3]/50 focus:bg-white";

  return (
    <div className="rounded-[16px] border border-[#0071e3]/20 bg-white p-4 shadow-[0_2px_10px_rgba(0,113,227,0.06)]">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-[#1d1d1f]">
        <UserCheck className="h-4 w-4 text-[#0071e3]" />
        <span>{card.title}</span>
      </div>
      <p className="mt-1 text-[11.5px] leading-relaxed text-[#6e6e73]">
        用于自动填充报销贴票单签名栏、校验国内发票抬头，以及区分日常交通与差旅。国外报销仅需收据时，公司抬头与税号可留空。
      </p>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="报销人姓名"
          className={inputCls}
        />
        <input
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          placeholder="所属部门"
          className={inputCls}
        />
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="职务"
          className={inputCls}
        />
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <input
          value={buyerName}
          onChange={(e) => setBuyerName(e.target.value)}
          placeholder="国内公司开票抬头（国外收据可留空）"
          className={inputCls}
        />
        <input
          value={buyerTaxId}
          onChange={(e) => setBuyerTaxId(e.target.value)}
          placeholder="纳税人识别号（国外收据可留空）"
          className={`${inputCls} apple-num`}
        />
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <input
          value={homeCity}
          onChange={(e) => setHomeCity(e.target.value)}
          placeholder="常驻办公城市（如：北京）"
          className={inputCls}
        />
        <input
          value={projectMappings}
          onChange={(e) => setProjectMappings(e.target.value)}
          placeholder="出差城市与项目对应（选填）"
          className={inputCls}
        />
      </div>

      <div className="mt-3.5 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() =>
            onAction(
              {
                card_id: card.card_id,
                action: "save_profile_config",
                payload: {
                  name,
                  department,
                  title,
                  buyerName,
                  buyerTaxId,
                  homeCity,
                  projectMappings,
                },
              },
              "已保存报销档案与偏好",
            )
          }
          className="apple-ease rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98]"
        >
          保存报销档案与偏好
        </button>
      </div>
    </div>
  );
}
