import { BrowserRouter } from 'react-router-dom';
import { AppRoutes } from './routes/AppRoutes.jsx';

export default function App({ clerkConfigured = false }) {
  return (
    <BrowserRouter>
      <AppRoutes clerkConfigured={clerkConfigured} />
    </BrowserRouter>
  );
}
