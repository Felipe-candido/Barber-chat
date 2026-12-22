package config

import (
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/joho/godotenv"
)

type Config struct {
	AppEnvironment                 string
	TrustedProxyCIDRs              string
	StripeMode                     string
	HTTPAddr                       string
	DatabaseURL                    string
	RabbitMQURL                    string
	SupabaseURL                    string
	SupabaseServiceRoleKey         string
	SupabasePublishableKey         string
	FrontendOrigin                 string
	HTTPTimeout                    time.Duration
	LogLevel                       slog.Level
	DBTimeout                      time.Duration
	OperationTimeout               time.Duration
	ShutdownTimeout                time.Duration
	WorkerInterval                 time.Duration
	DevFrontendOrigin              string
	StripeSecretKey                string
	StripeMonthlyPriceID           string
	StripeWebhookSecret            string
	StripePortalConfigurationID    string
	StripeTrialDays                int
	NotificationPlanningEnabled    bool
	NotificationDeliveryEnabled    bool
	NotificationAutomaticEnabled   bool
	NotificationPayloadActiveKeyID string
	NotificationPayloadKeys        map[string][]byte
	EvolutionBaseURL               string
	EvolutionAPIKey                string
	EvolutionWebhookURL            string
	EvolutionWebhookSecret         string
	EvolutionWebhookAddr           string
}

// Load reads the optional .env in the working directory, then validates settings.
// Process environment values take precedence, including explicitly empty values.
func Load() (Config, error) {
	fileValues, err := godotenv.Read(".env")
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		// Parser errors can contain file contents, including credentials.
		return Config{}, errors.New("could not read .env: check file access and KEY=VALUE syntax")
	}
	return load(func(key string) string {
		if value, exists := os.LookupEnv(key); exists {
			return value
		}
		return fileValues[key]
	})
}

func load(getenv func(string) string) (Config, error) {
	value := func(key, fallback string) string {
		if v := getenv(key); v != "" {
			return v
		}
		return fallback
	}
	c := Config{
		AppEnvironment:              value("APP_ENV", "development"),
		TrustedProxyCIDRs:           strings.TrimSpace(getenv("TRUSTED_PROXY_CIDRS")),
		StripeMode:                  value("STRIPE_MODE", "test"),
		HTTPAddr:                    value("HTTP_ADDR", "127.0.0.1:8080"),
		DatabaseURL:                 getenv("DATABASE_URL"),
		RabbitMQURL:                 getenv("RABBITMQ_URL"),
		SupabaseURL:                 strings.TrimSpace(getenv("SUPABASE_URL")),
		SupabaseServiceRoleKey:      strings.TrimSpace(getenv("SUPABASE_SERVICE_ROLE_KEY")),
		SupabasePublishableKey:      strings.TrimSpace(getenv("SUPABASE_PUBLISHABLE_KEY")),
		FrontendOrigin:              strings.TrimSpace(getenv("FRONTEND_ORIGIN")),
		DevFrontendOrigin:           strings.TrimSpace(getenv("DEV_FRONTEND_ORIGIN")),
		StripeSecretKey:             strings.TrimSpace(getenv("STRIPE_SECRET_KEY")),
		StripeMonthlyPriceID:        strings.TrimSpace(getenv("STRIPE_MONTHLY_PRICE_ID")),
		StripeWebhookSecret:         strings.TrimSpace(getenv("STRIPE_WEBHOOK_SECRET")),
		StripePortalConfigurationID: strings.TrimSpace(getenv("STRIPE_PORTAL_CONFIGURATION_ID")),
	}
	if c.FrontendOrigin == "" {
		c.FrontendOrigin = c.DevFrontendOrigin
	} else if c.DevFrontendOrigin != "" && c.FrontendOrigin != c.DevFrontendOrigin {
		return Config{}, errors.New("FRONTEND_ORIGIN and DEV_FRONTEND_ORIGIN must match when both are set")
	}
	if err := c.loadNotifications(getenv); err != nil {
		return Config{}, err
	}
	if err := c.loadEvolution(getenv); err != nil {
		return Config{}, err
	}
	if c.NotificationDeliveryEnabled && c.EvolutionBaseURL == "" {
		return Config{}, errors.New("notification delivery requires Evolution configuration")
	}
	if c.FrontendOrigin != "" {
		u, err := url.Parse(c.FrontendOrigin)
		if err != nil || u.Hostname() == "" || u.User != nil || u.Path != "" || u.ForceQuery || u.RawQuery != "" || strings.Contains(c.FrontendOrigin, "#") ||
			(u.Scheme != "https" && (u.Scheme != "http" || (u.Hostname() != "localhost" && !net.ParseIP(u.Hostname()).IsLoopback()))) {
			return Config{}, errors.New("FRONTEND_ORIGIN must be an exact HTTPS origin or an HTTP loopback origin")
		}
		if strings.HasSuffix(u.Host, ":") {
			return Config{}, errors.New("FRONTEND_ORIGIN has an invalid port")
		}
		if port := u.Port(); port != "" {
			n, err := strconv.Atoi(port)
			if err != nil || n < 1 || n > 65535 {
				return Config{}, errors.New("FRONTEND_ORIGIN has an invalid port")
			}
		}
	}
	if err := validateDeployment(c); err != nil {
		return Config{}, err
	}
	if c.StripeSecretKey != "" || c.StripeMonthlyPriceID != "" || c.StripePortalConfigurationID != "" {
		if !regexp.MustCompile(`^sk_`+c.StripeMode+`_[A-Za-z0-9_]+$`).MatchString(c.StripeSecretKey) || len(c.StripeSecretKey) > 512 {
			return Config{}, errors.New("STRIPE_SECRET_KEY must match STRIPE_MODE")
		}
		if !regexp.MustCompile(`^price_[A-Za-z0-9]+$`).MatchString(c.StripeMonthlyPriceID) || len(c.StripeMonthlyPriceID) > 255 {
			return Config{}, errors.New("STRIPE_MONTHLY_PRICE_ID must identify a Stripe price")
		}
		if c.FrontendOrigin == "" {
			return Config{}, errors.New("FRONTEND_ORIGIN is required for Stripe Checkout")
		}
	}
	if raw := strings.TrimSpace(getenv("STRIPE_TRIAL_DAYS")); raw != "" {
		days, err := strconv.Atoi(raw)
		if err != nil || days < 0 || days > 730 {
			return Config{}, errors.New("STRIPE_TRIAL_DAYS must be a whole number of days between 0 and 730")
		}
		c.StripeTrialDays = days
	}
	if c.StripePortalConfigurationID != "" && (!regexp.MustCompile(`^bpc_[A-Za-z0-9]+$`).MatchString(c.StripePortalConfigurationID) || len(c.StripePortalConfigurationID) > 255) {
		return Config{}, errors.New("STRIPE_PORTAL_CONFIGURATION_ID must identify a Stripe portal configuration")
	}
	if c.StripeWebhookSecret != "" {
		if !regexp.MustCompile(`^whsec_[A-Za-z0-9_]+$`).MatchString(c.StripeWebhookSecret) || len(c.StripeWebhookSecret) > 512 {
			return Config{}, errors.New("STRIPE_WEBHOOK_SECRET must be a valid server-side webhook signing key")
		}
		if c.StripeSecretKey == "" {
			return Config{}, errors.New("STRIPE_SECRET_KEY is required when STRIPE_WEBHOOK_SECRET is configured")
		}
	}
	_, port, err := net.SplitHostPort(c.HTTPAddr)
	n, portErr := strconv.Atoi(port)
	if err != nil || portErr != nil || n < 1 || n > 65535 {
		return Config{}, fmt.Errorf("HTTP_ADDR must contain a host and port between 1 and 65535")
	}
	if c.DevFrontendOrigin != "" {
		host, _, _ := net.SplitHostPort(c.HTTPAddr)
		if !net.ParseIP(host).IsLoopback() {
			return Config{}, fmt.Errorf("DEV_FRONTEND_ORIGIN requires a loopback IP in HTTP_ADDR")
		}
	}
	if c.DevFrontendOrigin != "" {
		u, err := url.Parse(c.DevFrontendOrigin)
		if err != nil || u.Scheme != "http" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || (u.Hostname() != "localhost" && !net.ParseIP(u.Hostname()).IsLoopback()) {
			return Config{}, errors.New("DEV_FRONTEND_ORIGIN must be an exact http loopback origin without path or credentials")
		}
		if u.Port() != "" {
			port, err := strconv.Atoi(u.Port())
			if err != nil || port < 1 || port > 65535 {
				return Config{}, errors.New("DEV_FRONTEND_ORIGIN has an invalid port")
			}
		}
	}
	if err := validateURL(c.DatabaseURL, "DATABASE_URL", "postgres", "postgresql"); err != nil {
		return Config{}, err
	}
	if c.RabbitMQURL != "" {
		if err := validateURL(c.RabbitMQURL, "RABBITMQ_URL", "amqp", "amqps"); err != nil {
			return Config{}, err
		}
	}
	if err := c.LogLevel.UnmarshalText([]byte(value("LOG_LEVEL", "INFO"))); err != nil {
		return Config{}, fmt.Errorf("LOG_LEVEL must be a valid slog level")
	}
	for _, setting := range []struct {
		key      string
		fallback string
		target   *time.Duration
	}{
		{"DB_TIMEOUT", "3s", &c.DBTimeout},
		{"OPERATION_TIMEOUT", "20s", &c.OperationTimeout},
		{"HTTP_TIMEOUT", "30s", &c.HTTPTimeout},
		{"SHUTDOWN_TIMEOUT", "10s", &c.ShutdownTimeout},
		{"WORKER_INTERVAL", "30s", &c.WorkerInterval},
	} {
		d, err := time.ParseDuration(value(setting.key, setting.fallback))
		if err != nil || d <= 0 {
			return Config{}, fmt.Errorf("%s must be a positive duration", setting.key)
		}
		*setting.target = d
	}
	return c, nil
}

func validateURL(raw, key string, schemes ...string) error {
	u, err := url.Parse(raw)
	if err == nil && u.Hostname() != "" {
		for _, scheme := range schemes {
			if u.Scheme == scheme {
				return nil
			}
		}
	}
	// Never return the raw value: connection URLs may contain credentials.
	return fmt.Errorf("%s must be a URL with a host and scheme %s", key, strings.Join(schemes, " or "))
}
