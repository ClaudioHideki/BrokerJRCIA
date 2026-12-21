export function BotDescription({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="bot-description">
      <label>
        Descrição do bot
        <textarea
          rows={3}
          disabled={disabled}
          value={value}
          maxLength={150}
          placeholder="Para que serve este bot?"
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <small>{value.length}/150</small>
    </div>
  );
}
