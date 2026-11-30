export function ErrorState({ message = 'Something went wrong.' }) {
  return <div role="alert">{message}</div>;
}
