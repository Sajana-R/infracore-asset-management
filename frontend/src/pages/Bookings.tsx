
import { useEffect, useState } from 'react';

import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';

type Asset = {
  id: string;
  name: string;
};

type BookingStatus = 'Pending' | 'Approved' | 'Returned' | 'Cancelled';

type Booking = {
  id: string;
  assetId: string;
  borrower: string;
  startDate: string;
  endDate: string;
  status: BookingStatus;
};

const emptyForm = {
  assetId: '',
  borrower: '',
  startDate: '',
  endDate: '',
};

function Bookings() {
  // Load registered assets
  const [assets] = useState<Asset[]>(() => {
    try {
      const saved = localStorage.getItem('infracore-assets');
      return saved ? (JSON.parse(saved) as Asset[]) : [];
    } catch {
      return [];
    }
  });

  // Load saved bookings
  const [bookings, setBookings] = useState<Booking[]>(() => {
    try {
      const saved = localStorage.getItem('infracore-bookings');
      return saved ? (JSON.parse(saved) as Booking[]) : [];
    } catch {
      return [];
    }
  });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');

  // Save booking changes
  useEffect(() => {
    localStorage.setItem(
      'infracore-bookings',
      JSON.stringify(bookings)
    );
  }, [bookings]);

  // Generate the next booking ID
  const generateBookingId = () => {
    const numbers = bookings.map((booking) => {
      const match = booking.id.match(/^BKG-(\d+)$/);
      return match ? Number(match[1]) : 0;
    });

    const nextNumber = Math.max(0, ...numbers) + 1;

    return `BKG-${String(nextNumber).padStart(3, '0')}`;
  };

  // Open booking form
  const handleOpen = () => {
    setForm(emptyForm);
    setError('');
    setOpen(true);
  };

  // Create a booking
  const handleSave = () => {
    if (
      !form.assetId ||
      !form.borrower.trim() ||
      !form.startDate ||
      !form.endDate
    ) {
      setError('Please complete all fields.');
      return;
    }

    if (form.startDate > form.endDate) {
      setError('Return date must be after the booking start date.');
      return;
    }

    // Check for overlapping active bookings
    const conflict = bookings.some((booking) => {
      if (
        booking.assetId !== form.assetId ||
        booking.status === 'Cancelled' ||
        booking.status === 'Returned'
      ) {
        return false;
      }

      return (
        form.startDate <= booking.endDate &&
        form.endDate >= booking.startDate
      );
    });

    if (conflict) {
      setError('This asset already has an active booking during these dates.');
      return;
    }

    const newBooking: Booking = {
      id: generateBookingId(),
      ...form,
      status: 'Pending',
    };

    setBookings((current) => [...current, newBooking]);

    setOpen(false);
    setForm(emptyForm);
    setError('');
  };

  // Cancel a booking
  const handleCancel = (id: string) => {
    setBookings((current) =>
      current.map((booking) =>
        booking.id === id
          ? { ...booking, status: 'Cancelled' }
          : booking
      )
    );
  };

  // Get asset name using asset ID
  const getAssetName = (assetId: string) => {
    return (
      assets.find((asset) => asset.id === assetId)?.name ??
      'Unknown Asset'
    );
  };

  // Status colours
  const getStatusColor = (
    status: BookingStatus
  ): 'warning' | 'success' | 'info' | 'error' => {
    switch (status) {
      case 'Approved':
        return 'success';
      case 'Returned':
        return 'info';
      case 'Cancelled':
        return 'error';
      default:
        return 'warning';
    }
  };

  return (
    <Box>

      {/* PAGE HEADING */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{
          mb: 3,
          justifyContent: 'space-between',
          alignItems: { xs: 'stretch', sm: 'center' },
        }}
      >
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 'bold' }}>
            Booking Management
          </Typography>

          <Typography color="text.secondary">
            Manage asset reservations and bookings.
          </Typography>
        </Box>

        <Button
          variant="contained"
          onClick={handleOpen}
          disabled={assets.length === 0}
        >
          Add New Booking
        </Button>
      </Stack>

      {assets.length === 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          No registered assets are available. Add assets before creating bookings.
        </Alert>
      )}

      {/* BOOKING TABLE */}
      <Paper
        elevation={0}
        sx={{
          border: '1px solid #E5E7EB',
          borderRadius: 3,
          overflow: 'hidden',
        }}
      >
        <Box sx={{ p: 2 }}>
          <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
            Registered Bookings
          </Typography>

          <Typography variant="body2" color="text.secondary">
            Total bookings: {bookings.length}
          </Typography>
        </Box>

        <TableContainer sx={{ overflowX: 'auto' }}>
          <Table sx={{ minWidth: 850 }}>

            <TableHead>
              <TableRow sx={{ backgroundColor: '#F5F7FB' }}>
                <TableCell><b>Booking ID</b></TableCell>
                <TableCell><b>Asset</b></TableCell>
                <TableCell><b>Borrower</b></TableCell>
                <TableCell><b>Start Date</b></TableCell>
                <TableCell><b>Return Date</b></TableCell>
                <TableCell><b>Status</b></TableCell>
                <TableCell align="center"><b>Actions</b></TableCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {bookings.length > 0 ? (
                bookings.map((booking) => (
                  <TableRow key={booking.id} hover>

                    <TableCell>{booking.id}</TableCell>

                    <TableCell>
                      {getAssetName(booking.assetId)}
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ display: 'block' }}
                      >
                        {booking.assetId}
                      </Typography>
                    </TableCell>

                    <TableCell>{booking.borrower}</TableCell>

                    <TableCell>{booking.startDate}</TableCell>

                    <TableCell>{booking.endDate}</TableCell>

                    <TableCell>
                      <Chip
                        size="small"
                        label={booking.status}
                        color={getStatusColor(booking.status)}
                      />
                    </TableCell>

                    <TableCell align="center">
                      {booking.status !== 'Cancelled' &&
                        booking.status !== 'Returned' && (
                          <Button
                            size="small"
                            color="error"
                            onClick={() => handleCancel(booking.id)}
                          >
                            Cancel
                          </Button>
                        )}
                    </TableCell>

                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={7} align="center">
                    <Typography color="text.secondary" sx={{ py: 3 }}>
                      No bookings available.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>

          </Table>
        </TableContainer>
      </Paper>

      {/* ADD BOOKING DIALOG */}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>Add New Booking</DialogTitle>

        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>

            {error && (
              <Alert severity="error">
                {error}
              </Alert>
            )}

            <TextField
              select
              label="Select Asset"
              fullWidth
              value={form.assetId}
              onChange={(event) =>
                setForm({
                  ...form,
                  assetId: event.target.value,
                })
              }
            >
              {assets.map((asset) => (
                <MenuItem key={asset.id} value={asset.id}>
                  {asset.id} - {asset.name}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              label="Borrower Name"
              fullWidth
              value={form.borrower}
              onChange={(event) =>
                setForm({
                  ...form,
                  borrower: event.target.value,
                })
              }
            />

            <TextField
              label="Booking Start Date"
              type="date"
              fullWidth
              slotProps={{ inputLabel: { shrink: true } }}
              value={form.startDate}
              onChange={(event) =>
                setForm({
                  ...form,
                  startDate: event.target.value,
                })
              }
            />

            <TextField
              label="Expected Return Date"
              type="date"
              fullWidth
              slotProps={{ inputLabel: { shrink: true } }}
              value={form.endDate}
              onChange={(event) =>
                setForm({
                  ...form,
                  endDate: event.target.value,
                })
              }
            />

          </Stack>
        </DialogContent>

        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setOpen(false)}>
            Cancel
          </Button>

          <Button
            variant="contained"
            onClick={handleSave}
          >
            Create Booking
          </Button>
        </DialogActions>
      </Dialog>

    </Box>
  );
}

export default Bookings;
