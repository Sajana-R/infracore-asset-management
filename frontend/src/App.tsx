
import { useState } from 'react';

import {
  Box,
  Button,
  CssBaseline,
  Divider,
  Paper,
  Stack,
  ThemeProvider,
  Typography,
  createTheme,
} from '@mui/material';

import {
  DashboardOutlined,
  Inventory2Outlined,
  EventAvailableOutlined,
  BuildOutlined,
  QrCode2Outlined,
  CloudUploadOutlined,
} from '@mui/icons-material';

// Create the application theme
const theme = createTheme({
  palette: {
    primary: {
      main: '#2457D6',
    },
    background: {
      default: '#F5F7FB',
    },
  },
  typography: {
    fontFamily: 'Arial, sans-serif',
  },
});

// Sidebar navigation items
const menuItems = [
  { name: 'Dashboard', icon: <DashboardOutlined /> },
  { name: 'Assets', icon: <Inventory2Outlined /> },
  { name: 'Bookings', icon: <EventAvailableOutlined /> },
  { name: 'Maintenance', icon: <BuildOutlined /> },
  { name: 'QR Scanner', icon: <QrCode2Outlined /> },
  { name: 'CSV Import', icon: <CloudUploadOutlined /> },
];

// Dashboard statistics
const statistics = [
  { title: 'Total Assets', value: '250' },
  { title: 'Available Assets', value: '180' },
  { title: 'In Use', value: '45' },
  { title: 'Maintenance', value: '25' },
];

function App() {

  const [activePage, setActivePage] = useState('Dashboard');

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />

      <Box
        sx={{
          display: 'flex',
          minHeight: '100vh',
          backgroundColor: '#F5F7FB',
        }}
      >

        {/* SIDEBAR */}
        <Box
          sx={{
            width: { xs: 75, sm: 240 },
            backgroundColor: '#FFFFFF',
            borderRight: '1px solid #E5E7EB',
            padding: { xs: 1, sm: 2 },
          }}
        >

          <Typography
            variant="h5"
            fontWeight="bold"
            color="primary"
            sx={{ mb: 1 }}
          >
            INFRACORE
          </Typography>

          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: { xs: 'none', sm: 'block' }, mb: 3 }}
          >
            Asset Management System
          </Typography>

          <Divider sx={{ mb: 2 }} />

          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: { xs: 'none', sm: 'block' }, mb: 1 }}
          >
            MAIN MENU
          </Typography>

          <Stack spacing={1}>
            {menuItems.map((item) => (
              <Button
                key={item.name}
                fullWidth
                startIcon={item.icon}
                onClick={() => setActivePage(item.name)}
                sx={{
                  justifyContent: 'flex-start',
                  color:
                    activePage === item.name
                      ? '#2457D6'
                      : '#64748B',
                  backgroundColor:
                    activePage === item.name
                      ? '#EAF0FF'
                      : 'transparent',
                  padding: 1.5,
                  '&:hover': {
                    backgroundColor: '#EAF0FF',
                  },
                  '& .MuiButton-startIcon': {
                    marginRight: { xs: 0, sm: 1 },
                  },
                }}
              >
                <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
                  {item.name}
                </Box>
              </Button>
            ))}
          </Stack>

        </Box>

        {/* MAIN DASHBOARD */}
        <Box sx={{ flexGrow: 1, minWidth: 0, p: { xs: 2, md: 4 } }}>

          {/* HEADER */}
          <Typography variant="h4" fontWeight="bold">
            {activePage}
          </Typography>

          <Typography color="text.secondary" sx={{ mb: 4 }}>
            Welcome to Infracore Asset Management System
          </Typography>

          {activePage === 'Dashboard' ? (
            <>
              <Typography variant="h5" fontWeight="bold" sx={{ mb: 2 }}>
                Dashboard Overview
              </Typography>

              {/* STATISTICS CARDS */}
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns:
                    'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: 2,
                  mb: 4,
                }}
              >
                {statistics.map((stat) => (
                  <Paper
                    key={stat.title}
                    elevation={0}
                    sx={{
                      padding: 3,
                      borderRadius: 3,
                      border: '1px solid #E5E7EB',
                    }}
                  >
                    <Typography color="text.secondary">
                      {stat.title}
                    </Typography>

                    <Typography
                      variant="h4"
                      fontWeight="bold"
                      sx={{ mt: 2 }}
                    >
                      {stat.value}
                    </Typography>
                  </Paper>
                ))}
              </Box>

              <Paper
                elevation={0}
                sx={{
                  padding: 3,
                  borderRadius: 3,
                  border: '1px solid #E5E7EB',
                }}
              >
                <Typography variant="h6" fontWeight="bold">
                  Recent Activities
                </Typography>

                <Typography color="text.secondary" sx={{ mt: 2 }}>
                  Your recent asset activities will appear here.
                </Typography>
              </Paper>
            </>
          ) : (
            <Paper
              elevation={0}
              sx={{ padding: 3, borderRadius: 3 }}
            >
              <Typography variant="h6">
                {activePage}
              </Typography>

              <Typography color="text.secondary" sx={{ mt: 1 }}>
                This section will be developed next.
              </Typography>
            </Paper>
          )}

        </Box>
      </Box>
    </ThemeProvider>
  );
}

export default App;
