package application

import (
	"context"
	"errors"
	"math"
	"time"

	"github.com/Felipe-candido/Barber-chat/internal/modules/notifications/domain"
	"github.com/google/uuid"
)

var ErrInvalidNotificationSettings = errors.New("invalid notification settings")
var ErrNotificationSettingsConflict = errors.New("notification settings changed")

type PublicNotificationOptions interface {
	WhatsAppEnabled(context.Context, string) (bool, error)
}

type NotificationSettings struct {
	Enabled                               bool
	DeliveryMode                          string
	ReminderLeadMinutes                   int
	Version                               int64
	DeliveryAvailable, AutomaticAvailable bool
	Templates                             *domain.MessageTemplates
}

type NotificationDashboardRow struct {
	AppointmentID uuid.UUID `json:"appointment_id"`
	Kind          string    `json:"kind"`
	DueAt         time.Time `json:"due_at"`
	Mode          string    `json:"mode"`
	Status        string    `json:"status"`
	Reason        string    `json:"reason,omitempty"`
}

type NotificationDashboardStore interface {
	Dashboard(context.Context, ConnectionScope) ([]NotificationDashboardRow, error)
}
type NotificationSettingsStore interface {
	Read(context.Context, ConnectionScope) (NotificationSettings, error)
	Save(context.Context, ConnectionScope, NotificationSettings) (NotificationSettings, error)
	WorkerAvailable(context.Context) (bool, error)
}
type ManageNotificationSettings struct {
	store                NotificationSettingsStore
	available, automatic bool
}

func NewManageNotificationSettings(store NotificationSettingsStore, available, automatic bool) *ManageNotificationSettings {
	return &ManageNotificationSettings{store, available, automatic}
}
func (u *ManageNotificationSettings) Dashboard(ctx context.Context, scope ConnectionScope) ([]NotificationDashboardRow, error) {
	store, ok := u.store.(NotificationDashboardStore)
	if !ok {
		return nil, ErrDeliveryNotConfigured
	}
	return store.Dashboard(ctx, scope)
}
func (u *ManageNotificationSettings) Read(ctx context.Context, s ConnectionScope) (NotificationSettings, error) {
	r, err := u.store.Read(ctx, s)
	r.DeliveryAvailable = u.available
	r.AutomaticAvailable = u.automatic
	if err == nil && u.automatic {
		r.AutomaticAvailable, err = u.store.WorkerAvailable(ctx)
	}
	return r, err
}
func (u *ManageNotificationSettings) Save(ctx context.Context, s ConnectionScope, input NotificationSettings) (NotificationSettings, error) {
	// Revalidate owner before revealing runtime capabilities, including writes.
	current, err := u.Read(ctx, s)
	if err != nil {
		return NotificationSettings{}, err
	}
	if input.Version < 0 || input.Version == math.MaxInt64 || (input.DeliveryMode != "request" && input.DeliveryMode != "automatic") || !(domain.Policy{Version: 1, ReminderLeadMinutes: input.ReminderLeadMinutes, DeliveryMode: input.DeliveryMode}).Valid() {
		return NotificationSettings{}, ErrInvalidNotificationSettings
	}
	if input.Enabled && !u.available {
		return NotificationSettings{}, ErrDeliveryNotConfigured
	}
	if input.Enabled && input.DeliveryMode == "automatic" && !current.AutomaticAvailable {
		return NotificationSettings{}, ErrInvalidNotificationSettings
	}
	if input.Templates == nil {
		input.Templates = current.Templates
	}
	if input.Templates != nil && !input.Templates.Valid() {
		return NotificationSettings{}, ErrInvalidNotificationSettings
	}
	r, err := u.store.Save(ctx, s, input)
	r.DeliveryAvailable = u.available
	r.AutomaticAvailable = current.AutomaticAvailable
	return r, err
}
